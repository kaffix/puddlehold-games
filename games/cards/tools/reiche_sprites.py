#!/usr/bin/env python3
# Draws the figures, items and scene props for the expansion "Die drei Reiche" (Sultanat, Shogunat).
# There is no image generator here, so each figure is a HerpDerp sprite from Siege, recolored and dressed
# with hand-placed pixel shapes (turbans, kabuto helmets, masks, smoke), or a small figure drawn from scratch.
# Shapes are drawn on a half-resolution layer and doubled, so they get the same chunky pixels and the thick
# dark outline of the HerpDerp set.
#   python3 tools/reiche_sprites.py [--siege ../siege] [--preview sheet.png]  ->  assets/art/dom_*.png
import argparse, colorsys, math, os
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'art')
INK = (43, 26, 14, 255)


class Lib:
    def __init__(self, siege):
        self.hd = os.path.join(siege, 'client', 'assets', 'herpderp')

    def get(self, key):
        im = Image.open(os.path.join(self.hd, key + '.png')).convert('RGBA')
        bb = im.getchannel('A').getbbox()
        return im.crop(bb)


# ---------------------------------------------------------------- recolor
def hsv_arrays(im):
    a = np.array(im).astype(float) / 255
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a[..., :3].max(-1), a[..., :3].min(-1)
    v = mx
    s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    d = np.maximum(mx - mn, 1e-6)
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    h = np.where(mx == mn, 0, h)
    return a, h, s, v


def recolor(im, rules):
    """rules: list of dict(h=(lo, hi) in degrees, s=min sat, v=(lo, hi), to=hue deg | None, sat=factor, val=factor, gray=bool)"""
    a, h, s, v = hsv_arrays(im)
    out = a.copy()
    hd = h * 360
    for r in rules:
        lo, hi = r.get('h', (0, 360))
        hm = (hd >= lo) & (hd <= hi) if lo <= hi else ((hd >= lo) | (hd <= hi))
        m = hm & (s >= r.get('s', 0.15)) & (s <= r.get('smax', 1.01)) & (v >= r.get('v', (0, 1))[0]) & (v <= r.get('v', (0, 1))[1]) & (a[..., 3] > 0)
        nh = (r['to'] / 360) if r.get('to') is not None else h
        ns = np.clip(s * r.get('sat', 1), 0, 1)
        nv = np.clip(v * r.get('val', 1), 0, 1)
        ys, xs = np.nonzero(m)
        for y, x in zip(ys, xs):
            hh = nh if np.isscalar(nh) else nh[y, x]
            rr, gg, bb = colorsys.hsv_to_rgb(hh, ns[y, x], nv[y, x])
            out[y, x, :3] = (rr, gg, bb)
    return Image.fromarray((out * 255).astype('uint8'), 'RGBA')


def fade_bottom(im, start=0.55, wisps=True):
    """Lower part turns into smoke: fades out and gets wavy edges."""
    a = np.array(im)
    h = a.shape[0]
    y0 = int(h * start)
    for y in range(y0, h):
        k = (y - y0) / max(1, h - y0)
        a[y, :, 3] = (a[y, :, 3] * max(0, 1 - k * 1.25)).astype('uint8')
        if wisps:
            shift = int(round(math.sin(y / 5) * 3 * k))
            a[y] = np.roll(a[y], shift, axis=0)
    return Image.fromarray(a, 'RGBA')


# ---------------------------------------------------------------- pixel shapes
class Layer:
    """Half-resolution drawing layer; shapes get a dark outline. Coordinates are full-size pixels."""
    def __init__(self, w, h):
        self.im = Image.new('RGBA', ((w + 1) // 2, (h + 1) // 2))
        self.d = ImageDraw.Draw(self.im)

    @staticmethod
    def _p(pts):
        return [(round(x / 2), round(y / 2)) for x, y in pts]

    def poly(self, pts, fill, outline=True):
        p = self._p(pts)
        if outline:
            self.d.polygon(p, fill=INK)
            # inner fill one half-pixel smaller: shrink toward centroid
            cx = sum(x for x, _ in p) / len(p); cy = sum(y for _, y in p) / len(p)
            q = [(x + (1 if x < cx - 0.5 else -1 if x > cx + 0.5 else 0), y + (1 if y < cy - 0.5 else -1 if y > cy + 0.5 else 0)) for x, y in p]
            self.d.polygon(q, fill=fill)
        else:
            self.d.polygon(p, fill=fill)

    def ell(self, box, fill, outline=True):
        x0, y0, x1, y1 = [round(c / 2) for c in box]
        if outline:
            self.d.ellipse([x0, y0, x1, y1], fill=INK)
            self.d.ellipse([x0 + 1, y0 + 1, x1 - 1, y1 - 1], fill=fill)
        else:
            self.d.ellipse([x0, y0, x1, y1], fill=fill)

    def rect(self, box, fill, outline=True):
        x0, y0, x1, y1 = [round(c / 2) for c in box]
        if outline:
            self.d.rectangle([x0, y0, x1, y1], fill=INK)
            self.d.rectangle([x0 + 1, y0 + 1, x1 - 1, y1 - 1], fill=fill)
        else:
            self.d.rectangle([x0, y0, x1, y1], fill=fill)

    def line(self, pts, fill, w=1):
        self.d.line(self._p(pts), fill=fill, width=w)

    def dot(self, x, y, fill, r=0):
        x, y = round(x / 2), round(y / 2)
        self.d.rectangle([x - r, y - r, x + r, y + r], fill=fill)

    def full(self, size):
        return self.im.resize((self.im.width * 2, self.im.height * 2), Image.NEAREST).crop((0, 0) + size)


def on(base, draw_fn, pad=(0, 0, 0, 0)):
    """Extends the canvas by pad (left, top, right, bottom), then draws shapes over the sprite."""
    l, t, r, b = pad
    w, h = base.width + l + r, base.height + t + b
    im = Image.new('RGBA', (w, h))
    im.alpha_composite(base, (l, t))
    lay = Layer(w, h)
    draw_fn(lay, l, t, base.width, base.height)
    im.alpha_composite(lay.full((w, h)))
    bb = im.getchannel('A').getbbox()
    return im.crop(bb)


def under(base, draw_fn, pad=(0, 0, 0, 0)):
    """Like on(), but the shapes sit behind the sprite (halos, smoke, hair)."""
    l, t, r, b = pad
    w, h = base.width + l + r, base.height + t + b
    lay = Layer(w, h)
    draw_fn(lay, l, t, base.width, base.height)
    im = lay.full((w, h))
    im.alpha_composite(base, (l, t))
    bb = im.getchannel('A').getbbox()
    return im.crop(bb)


def erase(im, box):
    a = np.array(im)
    x0, y0, x1, y1 = box
    a[max(0, y0):y1, max(0, x0):x1, 3] = 0
    return Image.fromarray(a, 'RGBA')


def blank(w, h):
    return Image.new('RGBA', (w, h))


# ---------------------------------------------------------------- reusable costume parts
GOLD = (242, 193, 78, 255)
GOLD_D = (196, 138, 40, 255)
WHITE = (246, 240, 226, 255)
RED = (200, 46, 40, 255)
BLACK = (40, 36, 44, 255)


def turban(L, cx, top, w, h, cloth=WHITE, jewel=RED, feather=True):
    """Round wrapped turban, jewel at the front (right side, sprites face right)."""
    L.ell([cx - w / 2, top, cx + w / 2, top + h], cloth)
    for i in range(1, 3):
        y = top + h * i / 3
        L.line([(cx - w / 2 + 6, y), (cx + w / 2 - 6, y - 4)], (200, 190, 170, 255), 1)
    jx = cx + w * 0.22
    L.ell([jx - 7, top + h * 0.38, jx + 7, top + h * 0.38 + 12], jewel)
    if feather:
        L.poly([(jx - 2, top + h * 0.4), (jx + 4, top - h * 0.55), (jx + 12, top - h * 0.4), (jx + 6, top + h * 0.3)], (250, 250, 250, 255))


def kabuto(L, cx, top, w, h, shell=BLACK, crest=GOLD):
    """Samurai helmet: dome, neck guard flaring out, golden V crest."""
    L.poly([(cx - w * 0.62, top + h * 0.95), (cx - w * 0.5, top + h * 0.45), (cx + w * 0.5, top + h * 0.45), (cx + w * 0.62, top + h * 0.95), (cx, top + h * 1.05)], shell)
    L.ell([cx - w / 2, top, cx + w / 2, top + h * 0.9], shell)
    L.rect([cx - w * 0.5, top + h * 0.62, cx + w * 0.5, top + h * 0.74], crest)
    fx = cx + w * 0.18
    L.poly([(fx, top + h * 0.35), (fx - w * 0.38, top - h * 0.55), (fx - w * 0.22, top - h * 0.6), (fx + 2, top + h * 0.1)], crest)
    L.poly([(fx, top + h * 0.35), (fx + w * 0.38, top - h * 0.55), (fx + w * 0.22, top - h * 0.6), (fx - 2, top + h * 0.1)], crest)
    L.ell([fx - 6, top + h * 0.2, fx + 6, top + h * 0.42], RED)


# ---------------------------------------------------------------- figures
def figures(lib):
    F = {}
    # Samurai: rusty knight in red lacquer with a golden crest
    b = recolor(lib.get('lancelot_idle'), [dict(h=(10, 45), s=.3, to=355, sat=1.1, val=.9), dict(h=(46, 70), s=.3, to=45)])
    F['dom_samurai'] = on(b, lambda L, x, y, w, h: kabuto(L, x + w * 0.5, y + 6, w * 0.62, h * 0.33, shell=(150, 28, 30, 255)), pad=(0, 30, 0, 0))

    # Shogun: the big emperor, crown swapped for a black kabuto, cloak in black and gold
    b = lib.get('barbarossa_idle')
    b = recolor(b, [dict(h=(345, 15), s=.35, to=275, sat=.6, val=.55)])
    b = erase(b, (0, 0, b.width, int(b.height * 0.17)))
    F['dom_shogun'] = on(b, lambda L, x, y, w, h: kabuto(L, x + w * 0.58, y + 2, w * 0.5, h * 0.3), pad=(0, 40, 0, 0))

    # Ninja: hooded torturer turns into a night-blue ninja with a face mask and a red headband
    b = recolor(lib.get('kuschelbaer_idle'), [dict(h=(0, 360), s=0, smax=.25, v=(0, .45), to=225, sat=2.2, val=.9),
                                             dict(h=(15, 45), s=.2, v=(0, .75), to=225, sat=.5, val=.6),
                                             dict(h=(300, 359), s=.15, to=0, sat=.2, val=.35), dict(h=(180, 250), s=.3, to=0, sat=.0, val=.3)])
    def ninja(L, x, y, w, h):
        L.poly([(x + w * 0.43, y + h * 0.40), (x + w * 0.80, y + h * 0.36), (x + w * 0.82, y + h * 0.52), (x + w * 0.45, y + h * 0.56)], (34, 38, 70, 255))
        L.rect([x + w * 0.36, y + h * 0.17, x + w * 0.78, y + h * 0.22], RED)
        L.poly([(x + w * 0.36, y + h * 0.18), (x + w * 0.18, y + h * 0.26), (x + w * 0.22, y + h * 0.3), (x + w * 0.38, y + h * 0.22)], RED)
    F['dom_ninja'] = on(b, ninja)

    # Sultan: the round red king becomes a kebab sultan in saffron with a huge turban
    b = lib.get('karl_idle')
    b = recolor(b, [dict(h=(350, 12), s=.55, v=(.35, 1), to=30, sat=1, val=1.0)])
    b = erase(b, (0, 0, b.width, int(b.height * 0.17)))
    F['dom_sultan'] = on(b, lambda L, x, y, w, h: turban(L, x + w * 0.52, y + h * 0.02, w * 0.62, h * 0.3, cloth=(244, 236, 214, 255), jewel=(40, 160, 90, 255)), pad=(0, 34, 0, 0))

    # Sultanin: the herb abbess in white and purple with a jeweled veil
    b = recolor(lib.get('hildegard_idle'), [dict(h=(70, 160), s=.2, to=280, sat=1.0), dict(h=(40, 65), s=.15, smax=.5, v=(.6, 1), to=48, sat=1.6)])
    def veil(L, x, y, w, h):
        L.poly([(x + w * 0.30, y + h * 0.07), (x + w * 0.66, y + h * 0.02), (x + w * 0.73, y + h * 0.12), (x + w * 0.38, y + h * 0.16)], (150, 80, 190, 255))
        L.ell([x + w * 0.52, y + h * 0.04, x + w * 0.6, y + h * 0.11], GOLD)
    F['dom_sultanin'] = on(b, veil)

    # Großwesir: the wizard in crimson and black, tall pointed hat, sinister
    F['dom_wesir'] = recolor(lib.get('nostradamus_idle'), [dict(h=(200, 260), s=.3, to=350, sat=1.0, val=.75), dict(h=(40, 70), s=.4, to=45)])
    # Sterndeuter: the same scholar type in purple with a small turban over the hat brim
    b = recolor(lib.get('nostradamus_idle'), [dict(h=(200, 260), s=.3, to=275, sat=.9, val=.95)])
    b = erase(b, (0, 0, b.width, int(b.height * 0.24)))
    F['dom_sterndeuter'] = on(b, lambda L, x, y, w, h: turban(L, x + w * 0.5, y + h * 0.0, w * 0.6, h * 0.3, cloth=(90, 60, 150, 255), jewel=GOLD), pad=(0, 30, 0, 0))

    # Dschinn: the monk with blue skin, purple robe, top knot, fading into smoke, holding his teapot bottle
    b = recolor(lib.get('monk_idle'), [dict(h=(0, 35), s=.15, smax=.6, v=(.55, 1), to=205, sat=1.5, val=1), dict(h=(15, 40), s=.3, v=(0, .6), to=280, sat=1.1, val=1.3),
                                      dict(h=(350, 12), s=.6, to=200, sat=.8), dict(h=(100, 160), s=.3, to=45, sat=1.2, val=1.4)])
    def topknot(L, x, y, w, h):
        L.ell([x + w * 0.30, y - 4, x + w * 0.46, y + 14], BLACK)
        L.rect([x + w * 0.33, y + 10, x + w * 0.43, y + 16], GOLD)
    F['dom_dschinn'] = fade_bottom(on(b, topknot, pad=(0, 10, 0, 0)), start=0.6)

    # Sonnenpriesterin: maid in saffron with a golden sun disk behind her head
    b = recolor(lib.get('vill2'), [dict(h=(190, 250), s=.3, to=35, sat=1.1, val=1.1)])
    def sun(L, x, y, w, h):
        cx, cy = x + w * 0.55, y + h * 0.22
        for k in range(12):
            a = k * math.pi / 6
            L.line([(cx + math.cos(a) * 30, cy + math.sin(a) * 30), (cx + math.cos(a) * 46, cy + math.sin(a) * 46)], GOLD, 2)
        L.ell([cx - 32, cy - 32, cx + 32, cy + 32], (255, 214, 92, 255))
    F['dom_priesterin'] = under(b, sun, pad=(20, 24, 20, 0))

    # Feuerschlucker: the striped mercenary in orange and yellow, little red fez
    b = recolor(lib.get('landsknecht_idle'), [dict(h=(330, 20), s=.4, to=18, sat=1.1), dict(h=(200, 270), s=.3, to=50, sat=1.1, val=1.2)])
    F['dom_feuerschlucker'] = b

    # Gewürzhändler: the indulgence seller loses the mitre and wears a green turban
    b = lib.get('ablass_idle')
    b = recolor(b, [dict(h=(345, 15), s=.5, to=150, sat=.8, val=.8)])
    b = erase(b, (0, 0, b.width, int(b.height * 0.36)))
    F['dom_gewuerz'] = on(b, lambda L, x, y, w, h: turban(L, x + w * 0.42, y + h * 0.22, w * 0.6, h * 0.22, cloth=(236, 196, 80, 255), jewel=RED, feather=False), pad=(0, 10, 0, 0))

    # Kamelreiter: ox from the wagon recolored sand with a hump, a boy in a turban on top
    ox = lib.get('oxram_idle')
    ox = ox.crop((int(ox.width * 0.53), 0, ox.width, ox.height))
    ox = recolor(ox, [dict(h=(0, 45), s=.2, to=36, sat=.7, val=1.35)])
    rider = recolor(lib.get('vill4'), [dict(h=(25, 60), s=.15, v=(.6, 1), to=10, sat=2.5, val=.9)])
    rider = on(rider, lambda L, x, y, w, h: turban(L, x + w * 0.55, y - 2, w * 0.7, h * 0.28, feather=False), pad=(0, 16, 0, 0))
    W_, H_ = ox.width + 10, ox.height + rider.height // 2 + 20
    cam = Image.new('RGBA', (W_, H_))
    lay = Layer(W_, H_)
    lay.ell([W_ * 0.26, H_ * 0.34, W_ * 0.62, H_ * 0.62], (214, 170, 100, 255))
    lay.poly([(W_ * 0.2, H_ * 0.5), (W_ * 0.62, H_ * 0.5), (W_ * 0.6, H_ * 0.62), (W_ * 0.22, H_ * 0.62)], (180, 40, 50, 255))
    cam.alpha_composite(ox, (5, H_ - ox.height))
    cam.alpha_composite(lay.full((W_, H_)))
    rs = rider
    cam.alpha_composite(rs, (int(W_ * 0.22), max(0, int(H_ * 0.56) - rs.height)))
    F['dom_kamel'] = cam.crop(cam.getchannel('A').getbbox())

    # Knappe: boy in a blue tunic holding a candle
    b = recolor(lib.get('vill4'), [dict(h=(25, 60), s=.15, v=(.6, 1), to=215, sat=2.5, val=.85)])
    def candle(L, x, y, w, h):
        cx, cy = x + w * 0.86, y + h * 0.55
        L.rect([cx - 4, cy - 16, cx + 4, cy + 4], WHITE)
        L.rect([cx - 10, cy + 2, cx + 10, cy + 8], GOLD)
        L.ell([cx - 4, cy - 30, cx + 4, cy - 16], (255, 200, 60, 255))
    F['dom_knappe'] = on(b, candle, pad=(0, 10, 12, 0))

    # Ordensritter: the robber knight cleaned up: white plume, golden trim
    F['dom_ordensritter'] = recolor(lib.get('raubritter_idle'), [dict(h=(345, 15), s=.5, v=(.3, 1), to=50, sat=.35, val=1.4)])
    # Ritter vom rückwärtigen Glied: black knight, looking backwards (flipped)
    F['dom_glied'] = recolor(lib.get('raubritter_idle'), [dict(h=(0, 360), s=0, smax=.2, v=(.3, .95), to=270, sat=1.5, val=.55)]).transpose(Image.FLIP_LEFT_RIGHT)

    # Gutachter: bald old monk-scribe in blue with a quill
    b = recolor(lib.get('vill3'), [dict(h=(15, 45), s=.3, v=(0, .8), to=215, sat=1, val=1.1)])
    def quill(L, x, y, w, h):
        L.poly([(x + w * 0.9, y + h * 0.25), (x + w * 1.05, y - h * 0.05), (x + w * 1.1, y), (x + w * 0.94, y + h * 0.3)], WHITE)
    F['dom_gutachter'] = on(b, quill, pad=(0, 10, 14, 0))

    # Kappa: small boy turned green with a turtle shell and a water dish on the head
    b = recolor(lib.get('vill4'), [dict(h=(0, 40), s=.12, smax=.65, v=(.55, 1), to=110, sat=1.8, val=.85), dict(h=(25, 60), s=.15, to=35, sat=1, val=.7),
                                  dict(h=(10, 35), s=.4, v=(0, .55), to=95, sat=1.2, val=.7)])
    def kappa(L, x, y, w, h):
        L.ell([x - 4, y + h * 0.36, x + w * 0.48, y + h * 0.82], (120, 90, 50, 255))
        L.line([(x + 6, y + h * 0.5), (x + w * 0.4, y + h * 0.62)], INK, 1)
        L.ell([x + w * 0.22, y - 4, x + w * 0.86, y + 12], (180, 214, 228, 255))
    F['dom_kappa'] = under(b, lambda L, x, y, w, h: None)
    F['dom_kappa'] = on(b, kappa, pad=(6, 6, 0, 0))

    # Yurei: pale ghost woman with long black hair, fading at the bottom
    b = recolor(lib.get('vill2'), [dict(h=(0, 360), s=.12, to=200, sat=.3, val=1.15), dict(h=(0, 360), s=0, smax=.12, v=(.7, 1), to=200, sat=1, val=1)])
    def hair(L, x, y, w, h):
        L.poly([(x + w * 0.2, y + h * 0.05), (x + w * 0.7, y), (x + w * 0.78, y + h * 0.2), (x + w * 0.58, y + h * 0.62), (x + w * 0.16, y + h * 0.66)], (24, 22, 30, 255))
    F['dom_yurei'] = fade_bottom(under(b, hair), start=0.55)

    # Pilzsammlerin: green-dress woman in red with a giant toadstool hat
    b = recolor(lib.get('vill6'), [dict(h=(90, 160), s=.3, to=20, sat=.9, val=.9)])
    def shroom(L, x, y, w, h):
        L.ell([x + w * 0.12, y - 6, x + w * 0.92, y + h * 0.22], (214, 40, 36, 255))
        for dx, dy in ((0.3, 0.05), (0.52, 0.01), (0.72, 0.08), (0.45, 0.13)):
            L.ell([x + w * dx - 5, y + h * dy - 4, x + w * dx + 5, y + h * dy + 4], WHITE, outline=False)
    F['dom_pilz'] = on(b, shroom, pad=(0, 12, 0, 0))

    # Tanuki: the wolf recolored into a raccoon dog with a dark eye mask and a leaf on the head
    b = recolor(lib.get('wolf_idle'), [dict(h=(0, 360), s=0, smax=.25, v=(.3, .9), to=28, sat=3, val=.85)])
    def tanuki(L, x, y, w, h):
        L.ell([x + w * 0.66, y + h * 0.18, x + w * 0.84, y + h * 0.36], (60, 40, 30, 255), outline=False)
        L.poly([(x + w * 0.62, y + h * 0.05), (x + w * 0.74, y - h * 0.22), (x + w * 0.8, y + h * 0.02)], (90, 170, 60, 255))
    F['dom_tanuki'] = on(b, tanuki, pad=(0, 20, 0, 0))

    # Kami: cave troll as a pale jade nature spirit with a sacred straw rope and paper streamers
    b = recolor(lib.get('cavetroll_idle'), [dict(h=(50, 110), s=.15, to=150, sat=.6, val=1.35), dict(h=(15, 45), s=.2, v=(0, .7), to=40, sat=.6, val=1.4)])
    def rope(L, x, y, w, h):
        L.poly([(x + w * 0.18, y + h * 0.5), (x + w * 0.7, y + h * 0.46), (x + w * 0.7, y + h * 0.53), (x + w * 0.18, y + h * 0.57)], (220, 190, 110, 255))
        for k in range(4):
            zx = x + w * (0.25 + k * 0.12)
            L.poly([(zx, y + h * 0.55), (zx + 8, y + h * 0.6), (zx, y + h * 0.65), (zx + 8, y + h * 0.7), (zx + 2, y + h * 0.71), (zx - 6, y + h * 0.65), (zx + 2, y + h * 0.6), (zx - 6, y + h * 0.56)], WHITE)
    F['dom_kami'] = on(b, rope)

    # Karakuri: wooden tea doll: boy in red kimono with pale wood face and a tea cup
    b = recolor(lib.get('vill4'), [dict(h=(0, 24), s=.15, smax=.65, v=(.55, 1), to=38, sat=.5, val=1.05),
                                  dict(h=(10, 35), s=.4, v=(0, .55), to=0, sat=0, val=.25), dict(h=(25, 60), s=.05, smax=.4, v=(.6, 1), to=355, sat=4, val=.8)])
    def cup(L, x, y, w, h):
        L.rect([x + w * 0.78, y + h * 0.5, x + w * 1.02, y + h * 0.62], (90, 140, 100, 255))
        L.line([(x + w * 0.8, y + h * 0.42), (x + w * 0.83, y + h * 0.36)], WHITE, 1)
        L.ell([x + w * 0.48, y + h * 0.55, x + w * 0.62, y + h * 0.68], GOLD_D)
    F['dom_karakuri'] = on(b, cup, pad=(0, 0, 8, 0))

    # Drawn from scratch: koi, frog, bamboo grove
    F['dom_koi'] = koi()
    F['dom_frosch'] = frog()
    F['dom_bambus'] = bamboo()
    return F


def eyes(L, x, y, r=7, look=1):
    L.ell([x - r, y - r, x + r, y + r], WHITE)
    L.rect([x + look * 2 - 2, y - 2, x + look * 2 + 3, y + 3], INK, outline=False)


def koi():
    w, h = 120, 76
    L = Layer(w, h)
    L.poly([(4, 18), (26, 34), (4, 54), (14, 36)], (240, 120, 40, 255))           # tail
    L.ell([16, 16, 108, 60], (250, 246, 236, 255))                                   # body
    L.ell([40, 18, 70, 40], (240, 110, 40, 255), outline=False)
    L.ell([62, 34, 88, 54], (240, 110, 40, 255), outline=False)
    L.ell([28, 36, 46, 52], (40, 36, 44, 255), outline=False)
    L.poly([(54, 56), (66, 72), (74, 56)], (240, 140, 60, 255))                      # fin
    L.poly([(50, 18), (64, 4), (76, 18)], (240, 140, 60, 255))
    eyes(L, 92, 32, 7)
    L.line([(100, 46), (108, 44)], INK, 1)
    L.line([(104, 46), (116, 56)], INK, 1)                                           # barbel
    return L.full((w, h))


def frog():
    w, h = 96, 72
    L = Layer(w, h)
    green, light = (92, 168, 64, 255), (176, 214, 112, 255)
    L.ell([10, 30, 86, 70], green)
    L.ell([26, 46, 70, 68], light, outline=False)
    L.ell([20, 14, 44, 38], green); L.ell([54, 14, 78, 38], green)
    eyes(L, 32, 26, 7); eyes(L, 66, 26, 7)
    L.line([(36, 50), (60, 50)], INK, 1)
    L.ell([4, 58, 26, 70], green); L.ell([70, 58, 92, 70], green)
    return L.full((w, h))


def bamboo():
    w, h = 150, 190
    L = Layer(w, h)
    stalk, dark = (120, 180, 70, 255), (80, 130, 50, 255)
    for i, (x, top) in enumerate(((30, 24), (66, 4), (104, 30))):
        L.rect([x - 10, top, x + 10, h - 16], stalk)
        for y in range(top + 30, h - 20, 34):
            L.rect([x - 12, y, x + 12, y + 5], dark)
        L.poly([(x + 8, top + 40), (x + 40, top + 22), (x + 14, top + 52)], (100, 190, 70, 255))
        L.poly([(x - 8, top + 70), (x - 38, top + 56), (x - 14, top + 82)], (100, 190, 70, 255))
    L.ell([52, 70, 80, 94], WHITE); L.ell([84, 70, 112, 94], WHITE)
    L.rect([66, 80, 72, 86], INK, outline=False); L.rect([98, 80, 104, 86], INK, outline=False)
    L.line([(52, 66), (78, 74)], INK, 2); L.line([(112, 66), (86, 74)], INK, 2)  # angry brows
    L.line([(70, 110), (96, 110)], INK, 2)
    L.rect([18, h - 18, 132, h - 4], (110, 80, 50, 255))                          # feet / roots
    return L.full((w, h))


# ---------------------------------------------------------------- items
def items():
    I = {}
    w, h = 150, 80
    L = Layer(w, h)
    L.poly([(10, 54), (40, 18), (146, 22), (116, 60)], (170, 40, 60, 255))
    L.poly([(30, 50), (50, 28), (124, 30), (104, 52)], (240, 190, 80, 255))
    L.poly([(52, 44), (62, 33), (102, 35), (92, 46)], (40, 90, 150, 255))
    for k in range(6):
        L.line([(12 + k * 21, 56 + (k % 2)), (8 + k * 21, 68)], GOLD, 1)
    I['dom_teppich'] = L.full((w, h))

    w, h = 170, 60
    L = Layer(w, h)
    L.poly([(40, 30), (150, 14), (166, 10), (150, 22), (42, 38)], (214, 222, 230, 255))   # blade
    L.line([(48, 33), (150, 17)], (250, 250, 255, 255), 1)
    L.ell([30, 18, 46, 48], GOLD_D)                                                         # tsuba
    L.rect([4, 26, 34, 40], (50, 40, 60, 255))                                              # grip
    for x in range(8, 32, 8):
        L.line([(x, 28), (x + 4, 38)], (200, 40, 40, 255), 1)
    I['dom_katana'] = L.full((w, h))

    w, h = 140, 90
    L = Layer(w, h)
    L.poly([(4, 40), (30, 50), (34, 58), (8, 50)], GOLD)                                    # spout
    L.ell([26, 38, 108, 76], GOLD)
    L.ell([54, 22, 84, 44], GOLD_D)
    L.ell([64, 12, 74, 24], GOLD)
    L.poly([(104, 48), (132, 40), (134, 66), (106, 64)], GOLD_D)                           # handle
    L.ell([50, 54, 64, 66], RED)
    L.line([(6, 36), (2, 20), (10, 6)], (180, 200, 255, 255), 2)                           # wish smoke
    I['dom_lampe'] = L.full((w, h))

    w, h = 150, 110
    L = Layer(w, h)
    L.rect([14, 10, 136, 100], (236, 214, 160, 255))
    L.ell([4, 4, 26, 106], (214, 186, 128, 255)); L.ell([124, 4, 146, 106], (214, 186, 128, 255))
    L.poly([(34, 30), (62, 22), (70, 46), (40, 56)], (110, 160, 90, 255))     # Königreich
    L.poly([(70, 62), (110, 58), (114, 86), (74, 90)], (222, 180, 90, 255))   # Sultanat
    L.poly([(92, 22), (118, 26), (112, 46), (94, 40)], (220, 120, 120, 255))  # Shogunat
    L.line([(40, 70), (60, 80), (52, 92)], (90, 120, 200, 255), 1)
    L.line([(66, 48), (80, 56)], RED, 1); L.line([(66, 56), (80, 48)], RED, 1)  # X marks the puddle
    I['dom_weltkarte'] = L.full((w, h))
    return I


# ---------------------------------------------------------------- scene props
def props():
    P = {}
    w, h = 120, 200
    L = Layer(w, h)
    L.poly([(54, h - 2), (58, 60), (66, 60), (70, h - 2)], (150, 110, 60, 255))
    for a in (-150, -110, -70, -30, 10):
        r = math.radians(a)
        L.poly([(62, 60), (62 + math.cos(r) * 56, 60 + math.sin(r) * 30 + 22), (62 + math.cos(r) * 40, 60 + math.sin(r) * 18 + 30)], (70, 150, 60, 255))
    L.ell([54, 54, 70, 70], (120, 80, 40, 255))
    P['dom_palme'] = L.full((w, h))

    w, h = 160, 170
    L = Layer(w, h)
    L.rect([20, 80, 140, h - 2], (236, 214, 170, 255))
    L.ell([30, 30, 130, 120], (236, 214, 170, 255))
    L.rect([28, 84, 132, 96], (60, 120, 150, 255))
    L.poly([(70, h - 2), (70, 120), (80, 108), (90, 120), (90, h - 2)], (60, 40, 30, 255))
    L.rect([77, 6, 83, 34], GOLD)
    L.rect([138, 40, 156, h - 2], (236, 214, 170, 255))
    L.poly([(136, 42), (147, 14), (158, 42)], (60, 120, 150, 255))
    P['dom_palast'] = L.full((w, h))

    w, h = 170, 150
    L = Layer(w, h)
    red = (200, 54, 40, 255)
    L.rect([30, 30, 44, h - 2], red); L.rect([126, 30, 140, h - 2], red)
    L.poly([(6, 18), (164, 18), (156, 34), (14, 34)], (40, 30, 30, 255))
    L.rect([20, 46, 150, 56], red)
    P['dom_torii'] = L.full((w, h))

    w, h = 140, 220
    L = Layer(w, h)
    for i, (y, ww) in enumerate(((150, 130), (100, 110), (54, 90))):
        L.rect([70 - ww * 0.36, y, 70 + ww * 0.36, y + 46], (230, 214, 190, 255))
        L.poly([(70 - ww / 2, y + 4), (70, y - 24), (70 + ww / 2, y + 4)], (60, 50, 60, 255))
    L.rect([66, 4, 74, 32], GOLD)
    L.rect([60, 172, 80, h - 2], (90, 40, 30, 255))
    P['dom_pagode'] = L.full((w, h))
    return P


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--siege', default=os.path.join(ROOT, '..', 'siege'))
    ap.add_argument('--preview')
    a = ap.parse_args()
    lib = Lib(a.siege)
    allimg = {**figures(lib), **items(), **props()}
    for k, im in allimg.items():
        # generated sprites (art/raw, tools/import_raw.py) replace the code-drawn ones
        if os.path.exists(os.path.join(ROOT, 'art', 'raw', k + '.png')):
            continue
        im.save(os.path.join(OUT, k + '.png'))
    if a.preview:
        cols = 8
        cw, ch = 220, 240
        rows = math.ceil(len(allimg) / cols)
        sheet = Image.new('RGBA', (cols * cw, rows * ch), (205, 200, 190, 255))
        d = ImageDraw.Draw(sheet)
        for i, (k, im) in enumerate(allimg.items()):
            f = min(1.6, (cw - 10) / im.width, (ch - 26) / im.height)
            im2 = im.resize((max(1, int(im.width * f)), max(1, int(im.height * f))), Image.NEAREST)
            x, y = (i % cols) * cw, (i // cols) * ch
            sheet.alpha_composite(im2, (x + (cw - im2.width) // 2, y + ch - 6 - im2.height))
            d.text((x + 4, y + 2), k, fill=(0, 0, 0, 255))
        sheet.save(a.preview)
    print(len(allimg), 'Bilder ->', OUT)


if __name__ == '__main__':
    main()
