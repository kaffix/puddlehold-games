#!/usr/bin/env python3
# Composes the card illustrations: a painted HerpDerp scene per color (sky, hills, props,
# ground texture) with the card's figures and effect sprites from the Siege HerpDerp set.
#   python3 tools/cardart.py [--siege ../siege] [id ...]  ->  assets/cards/<id>.webp
import argparse, json, math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from collections import deque

# Item and relic sprites are framed inventory icons; the scene needs the bare object.
FRAMED = ('item_', 'relic_')


def unframe(im):
    w, h = im.size
    m = round(min(w, h) * 0.15)
    im = im.crop((m, m, w - m, h - m))
    a = np.array(im).astype(int)
    edge = np.concatenate([a[1, :, :3], a[-2, :, :3], a[:, 1, :3], a[:, -2, :3]])
    bg = np.median(edge, axis=0)
    near = np.sqrt(((a[:, :, :3] - bg) ** 2).sum(axis=2)) < 60
    hh, ww = near.shape
    kill = np.zeros_like(near)
    q = deque()
    for y in range(hh):
        q.extend([(y, 0), (y, ww - 1)])
    for x in range(ww):
        q.extend([(0, x), (hh - 1, x)])
    while q:
        y, x = q.popleft()
        if y < 0 or x < 0 or y >= hh or x >= ww or kill[y, x] or not near[y, x]:
            continue
        kill[y, x] = True
        q.extend([(y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)])
    a[kill, 3] = 0
    # drop leftover frame specks: keep only sizeable opaque islands
    solid = a[:, :, 3] > 0
    seen = np.zeros_like(solid)
    comps = []
    for sy in range(hh):
        for sx in range(ww):
            if solid[sy, sx] and not seen[sy, sx]:
                pix, q = [], deque([(sy, sx)])
                seen[sy, sx] = True
                while q:
                    y, x = q.popleft()
                    pix.append((y, x))
                    for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                        if 0 <= ny < hh and 0 <= nx < ww and solid[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            q.append((ny, nx))
                comps.append(pix)
    big = max(len(c) for c in comps) if comps else 0
    for c in comps:
        if len(c) < big * 0.04:
            for y, x in c:
                a[y, x, 3] = 0
    out = Image.fromarray(a.astype('uint8'), 'RGBA')
    bb = out.getchannel('A').getbbox()
    return out.crop(bb) if bb else out

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'cards')
W, H = 360, 256
HZ = 150  # horizon
INK = (43, 26, 14, 255)

THEMES = {
    # sky bands top->bottom, hill colors far/near, ground texture, props (key, x, height, darken)
    'W': dict(sky=[(150, 196, 232), (176, 210, 236), (204, 224, 238), (232, 232, 222), (250, 236, 196)], sun=(255, 244, 190),
              hills=[(150, 186, 120), (118, 162, 92)], ground='tex_cobble',
              props=[('keep', 70, 95, .18), ('pillar', 300, 70, .05), ('statue', 20, 66, .05), ('bush', 345, 34, .05)]),
    'T': dict(sky=[(22, 30, 70), (30, 42, 92), (44, 58, 116), (64, 78, 138), (92, 98, 150)], moon=(240, 236, 200), stars=True,
              hills=[(46, 58, 96), (36, 46, 78)], ground='tex_darkstone',
              props=[('keep', 290, 110, .35), ('pillar', 30, 74, .25), ('pine', 340, 96, .4)]),
    'J': dict(sky=[(70, 64, 82), (92, 88, 92), (118, 116, 92), (140, 140, 96), (160, 156, 104)], moon=(214, 222, 150),
              hills=[(84, 82, 70), (64, 62, 56)], ground='tex_mud',
              props=[('keep_ruin', 290, 100, .3), ('rock', 40, 46, .2), ('barracks_ruin', 90, 60, .35)]),
    'B': dict(sky=[(150, 60, 50), (196, 86, 52), (226, 124, 64), (244, 166, 84), (252, 204, 120)], sun=(255, 226, 140),
              hills=[(150, 110, 60), (122, 88, 48)], ground='tex_dirt',
              props=[('house_a', 300, 92, .2), ('hay', 40, 40, .1), ('house_b', 64, 80, .25), ('fence', 352, 30, .1)]),
    'M': dict(sky=[(110, 180, 230), (138, 196, 236), (166, 212, 238), (196, 228, 236), (222, 238, 220)], sun=(255, 246, 196),
              hills=[(92, 160, 84), (66, 134, 62)], ground='tex_grass',
              props=[('oak', 36, 120, .08), ('pine', 318, 130, .1), ('bush', 290, 38, .05), ('pine', 352, 104, .2)]),
    'X': dict(sky=[(92, 70, 52), (110, 84, 60), (126, 96, 66), (140, 108, 74), (150, 118, 82)],
              hills=[(104, 80, 56), (88, 66, 46)], ground='tex_sand', wall=True,
              props=[('barrels', 40, 60, .15), ('crate', 320, 44, .15), ('sacks', 290, 34, .15), ('chest', 70, 36, .1)]),
}

# Per card: figures (key, x center, height, flip), fx (key, x, y center, width), theme override,
# ground props. Missing entries fall back to the card's own sprite in the middle.
SPEC = {
    # white
    'w_glaube': dict(fig=[('relicGuard_idle', 180, 150)], fx=[('fx_divineShield_2', 180, 150, 250)]),
    'w_schild': dict(fig=[('monk_idle', 110, 96), ('vill3', 180, 110), ('monk_idle', 250, 96, True)], fx=[('fx_indulgenceShield_2', 180, 130, 300)]),
    'w_dinkel': dict(fig=[('hildegard_cast3', 160, 150)], fx=[('fx_herbHeal_2', 220, 160, 170)]),
    'w_exkom': dict(fig=[('papst_cast4', 110, 160), ('raubritter_hit1', 262, 128, True)], fx=[('fx_banish_2', 262, 196, 190)]),
    'w_prozession': dict(fig=[('monk_walk2', 90, 96), ('monk_walk5', 170, 104), ('monk_walk3', 252, 112)], fx=[('fx_revelation_2', 180, 70, 220)]),
    'w_absolution': dict(fig=[('raubritter_dead2', 100, 70), ('peasant_dead2', 260, 64, True)], fx=[('fx_greatAbsolution_2', 180, 120, 330)]),
    'w_fastenzeit': dict(fig=[('stall', 270, 120), ('gen_w_fastenzeit', 150, 175)], fx=[('fx_holyAura_2', 150, 200, 170, True)]),
    'w_magd': dict(fig=[('gen_w_magd', 180, 172)]),
    'w_bruder': dict(fig=[('gen_w_bruder', 180, 172)]),
    # blue
    't_laufbursche': dict(fig=[('gen_t_laufbursche', 180, 168)]),
    't_gans': dict(fig=[('gen_t_gans', 180, 160)]),
    't_amtsschimmel': dict(fig=[('landsknecht_hit1', 180, 130)], fx=[('fx_civilService_2', 180, 120, 250)]),
    't_formfehler': dict(fig=[('johann_idle', 130, 150), ('proj_scroll_1', 250, 40)], fx=[('fx_loadingStop_2', 250, 110, 150)]),
    't_ausland': dict(fig=[('raubritter_hit2', 180, 130)], fx=[('fx_teleport_2', 180, 170, 240)]),
    't_fernrohr': dict(fig=[('nostradamus_idle', 140, 150), ('item_spyglass', 250, 60)], fx=[('fx_visionPct_2', 250, 80, 150)]),
    't_studium': dict(fig=[('nostradamus_cast3', 150, 150), ('relic_kerze', 270, 50)], fx=[('fx_tome_2', 220, 90, 150)]),
    't_moll': dict(fig=[('barde_cast4', 120, 140), ('landsknecht_hit2', 270, 110, True)], fx=[('fx_offKey_2', 210, 100, 190)]),
    't_fluch': dict(fig=[('lancelot_hit1', 180, 140)], fx=[('fx_plagueProphecy_2', 180, 120, 240)]),
    't_apokalypse': dict(fig=[('peasant_hit1', 90, 80), ('monk_hit1', 270, 80, True)], fx=[('fx_endOfDays_2', 180, 100, 300)]),
    # black
    'j_totengraeber': dict(fig=[('gen_j_totengraeber', 180, 172)]),
    'j_unkraut': dict(fig=[('glyphosat_cast4', 120, 150), ('wolf_hit1', 270, 80, True)], fx=[('fx_weedKiller_2', 260, 170, 170)]),
    'j_liebe': dict(fig=[('gen_j_liebe', 140, 185), ('landsknecht_dead2', 270, 70, True)], fx=[('fx_bearHug_2', 260, 130, 130)]),
    'j_pestjahr': dict(fig=[('rat_idle', 90, 40), ('rat_idle', 150, 44), ('peasant_dead3', 260, 64)], fx=[('fx_corrosiveFog_2', 180, 150, 300)]),
    'j_wucher': dict(fig=[('raubritter_idle', 140, 150), ('coins', 250, 40), ('coins2', 290, 34)], fx=[('fx_greedAura_2', 160, 140, 220)]),
    'j_zehnte': dict(fig=[('gen_j_zehnte', 130, 175), ('peasant_hit1', 275, 110, True), ('coins2', 215, 30)], fx=[('fx_taxShot_2', 240, 120, 130)]),
    'j_nebel': dict(fig=[('rat_idle', 260, 40)], fx=[('fx_corrosiveFog_2', 160, 150, 330), ('fx_tele_poison_2', 260, 190, 100)]),
    'j_kahlschlag': dict(fig=[('pine', 110, 140), ('oak', 250, 130)], fx=[('fx_clearCutting_2', 180, 150, 320)]),
    # red
    'b_erntehelfer': dict(fig=[('gen_b_erntehelfer', 180, 172)]),
    'b_duenger': dict(fig=[('peasant_attack3', 110, 120), ('raubritter_hit1', 270, 120, True)], fx=[('fx_fertilizerBlast_2', 260, 170, 200)]),
    'b_banner': dict(fig=[('jeanne_attack3', 160, 160)], fx=[('fx_bannerCharge_2', 180, 130, 300)]),
    'b_einschlag': dict(fig=[('lancelot_hit2', 180, 130)], fx=[('fx_doomMeteor_2', 180, 140, 260)]),
    'b_hetz': dict(fig=[('peasant_attack3', 70, 106), ('peasant_attack4', 290, 106, True), ('gen_b_hetz', 180, 185)]),
    'b_orleans': dict(fig=[('jeanne_attack4', 140, 160)], fx=[('fx_blazingFaith_2', 210, 140, 300)]),
    'b_bierfest': dict(fig=[('stall', 100, 130), ('monk_idle', 210, 110), ('landsknecht_idle', 290, 130, True)], fx=[('fx_concert_2', 210, 80, 140)]),
    # green
    'm_kraeuterweib': dict(fig=[('gen_m_kraeuterweib', 180, 172)]),
    'm_busch': dict(fig=[('robin_idle', 180, 150)], fx=[('fx_bushCamo_2', 180, 170, 240)]),
    'm_bitterwurz': dict(fig=[('relic_gral', 180, 100)], fx=[('fx_nettleField_2', 180, 175, 320, True)]),
    'm_kamille': dict(fig=[('vill6', 180, 140)], fx=[('fx_chamomileAura_2', 180, 180, 280)]),
    'm_umarmung': dict(fig=[('cavetroll_attack3', 130, 170), ('wolf_hit1', 280, 80, True)], fx=[('fx_bearHug_2', 230, 120, 170)]),
    'm_rudel': dict(fig=[('wolf_idle', 110, 84), ('wolf_attack3', 250, 84, True)], fx=[('fx_roar_2', 180, 110, 260)]),
    'm_wurstbrot': dict(fig=[('pig_idle', 130, 90), ('relic_wurstbrot', 250, 80)], fx=[('fx_tele_buff_2', 250, 150, 140)]),
    # colorless
    'r_gral': dict(fig=[('relic_gral', 180, 130)], fx=[('fx_holyAura_2', 180, 210, 240, True)]),
    'r_ente': dict(fig=[('relic_ente', 180, 120)]),
    'r_trank': dict(fig=[('item_potHealth', 180, 130)], fx=[('fx_heal_2', 180, 190, 200, True)]),
    'r_zweihaender': dict(fig=[('item_greatsword', 180, 160)]),
    'r_stiefel': dict(fig=[('item_boots', 180, 130)]),
    'r_kettenhemd': dict(fig=[('item_mail', 180, 140)]),
    'r_dolch': dict(fig=[('item_dagger', 180, 140)], fx=[('fx_tele_danger_2', 180, 215, 200, True)]),
    'r_mauer': dict(fig=[('gen_r_mauer', 180, 170)], theme='B'),
}

# Figures that are taller than wide need less height to look the same size.
CREATURE_H = 168
FLIP_CREATURES = set()


class Lib:
    def __init__(self, siege, cards):
        self.hd = os.path.join(siege, 'client', 'assets', 'herpderp')
        self.art = os.path.join(cards, 'assets', 'art')
        self.cache = {}

    def get(self, key):
        if key in self.cache:
            return self.cache[key]
        for d in (self.hd, self.art):
            p = os.path.join(d, key + '.png')
            if os.path.exists(p):
                im = Image.open(p).convert('RGBA')
                if key.startswith(FRAMED) and d == self.hd:
                    im = unframe(im)
                bb = im.getchannel('A').getbbox()
                im = im.crop(bb) if bb else im
                self.cache[key] = im
                return im
        raise FileNotFoundError(key)


def harden(im):
    a = im.getchannel('A').point(lambda v: 255 if v > 120 else 0)
    im.putalpha(a)
    return im


def scaled(im, h=None, w=None, flip=False):
    f = (h / im.height) if h else (w / im.width)
    if w and h:
        f = min(h / im.height, w / im.width)
    size = (max(1, round(im.width * f)), max(1, round(im.height * f)))
    out = im.resize(size, Image.NEAREST if abs(f - round(f)) < 0.02 and f >= 1 else Image.LANCZOS)
    if flip:
        out = out.transpose(Image.FLIP_LEFT_RIGHT)
    return harden(out)


def shade(im, k, toward=(30, 20, 40)):
    if k <= 0:
        return im
    r, g, b, a = im.split()
    over = Image.new('RGB', im.size, toward)
    rgb = Image.blend(im.convert('RGB'), over, k)
    out = rgb.convert('RGBA')
    out.putalpha(a)
    return out


def hill(d, y, amp, seed, col, w=W):
    rnd = random.Random(seed)
    ph = [rnd.uniform(0, 6.28) for _ in range(3)]
    pts = [(0, H)]
    for x in range(0, w + 6, 6):
        yy = y - amp * (0.55 * math.sin(x / 70 + ph[0]) + 0.3 * math.sin(x / 31 + ph[1]) + 0.15 * math.sin(x / 13 + ph[2]))
        pts.append((x, yy))
    pts.append((w, H))
    d.polygon(pts, fill=INK)
    d.polygon([(x, yy + 3) for x, yy in pts], fill=col + (255,))


def painted(theme):
    # Painted background from ChatGPT (art/raw/bg_<theme>.png), cropped to cover the card.
    p = os.path.join(ROOT, 'art', 'raw', f'bg_{theme}.png')
    if not os.path.exists(p):
        return None
    im = Image.open(p).convert('RGBA')
    f = max(W / im.width, H / im.height)
    im = im.resize((round(im.width * f), round(im.height * f)), Image.LANCZOS)
    x = (im.width - W) // 2
    y = im.height - H  # keep the ground
    im = im.crop((x, y, x + W, y + H))
    # pixel grid like the sprites: half resolution, small palette, doubled
    small = im.convert('RGB').resize((W // 2, H // 2), Image.LANCZOS).quantize(colors=64, dither=Image.Dither.NONE).convert('RGBA')
    return small.resize((W, H), Image.NEAREST)


def background(lib, theme, seed):
    bg = painted(theme)
    if bg is not None:
        return bg
    t = THEMES[theme]
    im = Image.new('RGBA', (W, H), t['sky'][0] + (255,))
    d = ImageDraw.Draw(im)
    bands = t['sky']
    bh = HZ / len(bands)
    for i, c in enumerate(bands):
        d.rectangle([0, round(i * bh), W, round((i + 1) * bh) + 1], fill=c + (255,))
    rnd = random.Random(seed)
    if t.get('stars'):
        for _ in range(26):
            x, y = rnd.randrange(W), rnd.randrange(HZ - 40)
            s = rnd.choice([2, 2, 4])
            d.rectangle([x, y, x + s - 1, y + s - 1], fill=(255, 248, 210, 255))
    disc = t.get('sun') or t.get('moon')
    if disc:
        cx, cy, r = rnd.choice([60, 290]), 40, 20
        d.ellipse([cx - r - 3, cy - r - 3, cx + r + 3, cy + r + 3], fill=INK)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=disc + (255,))
        if t.get('moon'):
            d.ellipse([cx - r + 10, cy - r - 4, cx + r + 10, cy + r - 4], fill=bands[1] + (255,))
    if t.get('wall'):
        # storeroom: plank wall instead of sky
        for x in range(0, W, 40):
            d.rectangle([x, 0, x + 39, HZ], fill=(118 + (x // 40 % 2) * 10, 80, 48, 255))
            d.line([x, 0, x, HZ], fill=INK, width=3)
        d.line([0, HZ - 50, W, HZ - 50], fill=INK, width=3)
    else:
        hill(d, HZ - 34, 14, seed, t['hills'][0])
    # far props sit on the far hill line
    for key, x, h, dk in t['props']:
        try:
            p = scaled(lib.get(key), h=h)
        except FileNotFoundError:
            continue
        p = shade(p, dk, toward=bands[2])
        im.alpha_composite(p, (round(x - p.width / 2), HZ + 6 - p.height))
    if not t.get('wall'):
        hill(ImageDraw.Draw(im), HZ + 4, 6, seed + 7, t['hills'][1])
    # ground
    tex = lib.get(t['ground']).resize((128, 128), Image.NEAREST)
    g = Image.new('RGBA', (W, H - HZ))
    for x in range(0, W, 128):
        for y in range(0, H - HZ, 128):
            g.paste(tex, (x, y))
    g = shade(g, .1, toward=(40, 30, 20))
    im.alpha_composite(g, (0, HZ))
    d = ImageDraw.Draw(im)
    pts = [(x, HZ + 2 * math.sin(x / 17 + seed)) for x in range(0, W + 4, 4)]
    d.line(pts, fill=INK, width=4)
    return im


def place(im, spr, x, foot):
    im.alpha_composite(spr, (round(x - spr.width / 2), round(foot - spr.height)))


def vignette(im):
    v = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(v)
    d.rectangle([0, 0, W, H], fill=90)
    d.ellipse([-60, -50, W + 60, H + 70], fill=0)
    v = v.filter(ImageFilter.GaussianBlur(28))
    dark = Image.new('RGBA', (W, H), (20, 12, 6, 255))
    dark.putalpha(v)
    im.alpha_composite(dark)
    return im


def render(lib, card):
    cid = card['id']
    spec = SPEC.get(cid, {})
    color = card.get('color') or 'X'
    theme = spec.get('theme', color)
    seed = sum(map(ord, cid))
    im = background(lib, theme, seed)
    foot = H - 14
    if card['type'] == 'pfuetze':
        p = scaled(lib.get(card['art']), w=300)
        place(im, p, W / 2, H - 6)
    else:
        for f in spec.get('fx', []):
            if len(f) > 4 and f[4]:
                fx = scaled(lib.get(f[0]), w=f[3])
                im.alpha_composite(fx, (round(f[1] - fx.width / 2), round(f[2] - fx.height / 2)))
    if card['type'] == 'pfuetze':
        pass
    elif 'fig' in spec:
        for f in spec['fig']:
            key, x, h = f[:3]
            flip = len(f) > 3 and f[3]
            place(im, scaled(lib.get(key), h=h, w=330, flip=flip), x, foot)
    else:
        spr = lib.get(card['art'])
        h = CREATURE_H if spr.height >= spr.width * 0.8 else CREATURE_H * 0.78
        place(im, scaled(spr, h=h, w=320, flip=cid in FLIP_CREATURES), W / 2, foot)
    for f in spec.get('fx', []):
        if len(f) > 4 and f[4]:
            continue
        key, x, y, w = f[:4]
        fx = scaled(lib.get(key), w=w)
        im.alpha_composite(fx, (round(x - fx.width / 2), round(y - fx.height / 2)))
    return vignette(im).convert('RGB')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--siege', default=os.path.join(ROOT, '..', 'siege'))
    ap.add_argument('--preview')
    ap.add_argument('ids', nargs='*')
    a = ap.parse_args()
    cards = json.loads(os.popen(f"node -e \"import('{ROOT}/js/cards.js').then(m=>console.log(JSON.stringify(Object.values(m.CARDS).map(c=>({{id:c.id,type:c.type,color:c.color,art:c.art}})))))\"").read())
    lib = Lib(a.siege, ROOT)
    os.makedirs(OUT, exist_ok=True)
    done = []
    for c in cards:
        if a.ids and c['id'] not in a.ids:
            continue
        try:
            img = render(lib, c)
        except FileNotFoundError as e:
            # e.g. saga art of the realms set, rendered by tools/cardart_reiche.py
            print('übersprungen:', c['id'], e)
            continue
        img.save(os.path.join(OUT, c['id'] + '.webp'), quality=86, method=6)
        done.append(img)
    if a.preview and done:
        cols = 6
        sheet = Image.new('RGB', (cols * (W // 2 + 4), math.ceil(len(done) / cols) * (H // 2 + 4)), (30, 20, 10))
        for i, img in enumerate(done):
            sheet.paste(img.resize((W // 2, H // 2), Image.LANCZOS), ((i % cols) * (W // 2 + 4), (i // cols) * (H // 2 + 4)))
        sheet.save(a.preview)
    print(f'{len(done)} Bilder -> {OUT}')


if __name__ == '__main__':
    main()
