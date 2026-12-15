#!/usr/bin/env python3
"""Builds the HerpDerp sprite source atlas for the board from the Feudal Siege art.

Usage: python3 scripts/herpderp-sprites.py [SRC] [--ss N] [--format webp|png]

SRC defaults to ../siege/client/assets/herpderp (the repo `siege`, next to this one).

Every frame is resampled once (Lanczos) to its final size on the board, at SS times the world
scale (textures.ts paints at SS as well, BoardScene shows them at 1/SS), so the game never
rescales pixel art at runtime. Output: src/render/herpderp/sprites.webp (lossless, 224 colours) + sprites.json
(frame -> x, y, w, h and the foot anchor ax, ay in output pixels).
"""
import json
import argparse
import pathlib
import sys

from PIL import Image

SS = 3          # supersample factor, must match SS in src/render/textures.ts (overridable with --ss for experiments)
COLORS = 224    # palette size of the PNG (see below)
CS = 80         # world pixels per cell, must match CS in src/render/textures.ts
U = CS * SS     # output pixels per cell

# Sizes are in board cells, measured on a 390 px phone (one cell = 33 CSS px): every figure fits
# inside its own cell so neighbouring towers, the road and the HUD previews stay readable.
# Irrgarten creep kind -> (HerpDerp figure, height in cells)
CREEPS = {
    'bettler': ('peasant', 0.56),
    'raeuber': ('poacher', 0.58),
    'haendler': ('ablass', 0.6),
    'soldat': ('landsknecht', 0.6),
    'krieger': ('monk', 0.62),
    'ritter': ('raubritter', 0.66),
    'hauptmann': ('relicGuard', 0.68),
    'rabe': ('rabe', 74 / U),  # native 2x size (37 px at 1x): no resampling, stays crisp
    'boss1': ('titheCount', 0.9),
    'boss2': ('papst', 0.92),
    'boss3': ('barbarossa', 0.95),
    'jaeger': ('wolf', 0.55),  # hunter variant: chases the hero
    # Zaunwacht foes (wilderer, wolf and raubritter use the poacher, wolf and raubritter frames above)
    'ratte': ('rat', 0.42),
    'huhn': ('battleChicken', 0.48),
    'schwein': ('pig', 0.55),
    'zehntgraf': ('titheCount', 0.66),
    'troll': ('cavetroll', 0.85),
    'schwarzritter': ('blackKnight', 0.95),
}
FIG_MAXW = 0.92  # no figure is wider than this (cells)
HEROES = {'zauberer': 'nostradamus', 'ritter': 'lancelot', 'amazone': 'jeanne', 'koch': 'hildegard'}
HERO_H = 0.7
TOWERS = {'bogen': 'robin', 'katapult': 'catapult', 'netz': 'barde', 'gift': 'glyphosat', 'moench': 'monk', 'lands': 'landsknecht'}
TOWER_H = 0.56  # figure height on the plinth, in cells
TOWER_MAXW = 0.8
WALK, DEAD = 6, 4
# Directional views of the Siege sheets (idle and walk only): S, SE, NE, N. SW, NW and W are
# SE, NE and the side view mirrored on the board (see BoardScene viewOf).
VIEWS = ('s', 'se', 'ne', 'n')

# name -> (source, box (w, h) in cells: the image fits inside, keeping its aspect)
PROPS = {
    'gate': ('barracks', (1.3, 1.05)),
    'castle0': ('keep', (1.45, 1.45)),
    'castle1': ('keep_damaged', (1.45, 1.45)),
    'castle2': ('keep_ruin', (1.45, 1.45)),
    'oak': ('oak', (1.0, 1.1)),
    'oak2': ('oak2', (1.0, 1.1)),
    'pine': ('pine', (0.9, 1.15)),
    'bush': ('bush', (0.7, 0.7)),
    'bush2': ('bush2', (0.7, 0.7)),
    'hedge': ('hedge', (0.8, 0.8)),
    'rock': ('rock', (0.62, 0.62)),
    'boulder': ('boulder', (0.5, 0.5)),
    'p_arrow': ('proj_arrow_0', (0.42, 0.2)),
    'p_boulder': ('proj_boulder_0', (0.26, 0.26)),
    'p_vial': ('proj_vial_0', (0.3, 0.3)),
    'p_orb': ('proj_orb_0', (0.36, 0.36)),
    'p_fire': ('tim_fireball', (0.62, 0.62)),
    'p_note': ('proj_note_0', (0.3, 0.3)),
    'p_herb': ('proj_herb_0', (0.4, 0.2)),
    'p_bottle': ('proj_bottle_0', (0.32, 0.32)),
    # variants and theme maps: torch, portcullis, pressure plate, cellar pillar, rubble, slam trap (down = 4, up = 1)
    'torch': ('brazier', (0.5, 0.8)),
    'fence': ('fence', (0.95, 0.8)),
    'lever': ('pad_shop', (0.86, 0.62)),
    'pillar': ('pillar', (0.6, 0.95)),
    'rubble': ('boulder', (0.42, 0.34)),
    'barrels': ('barrels', (0.8, 0.8)),
    'crate': ('crate', (0.7, 0.7)),
    # status and marker sprites (pixel-sprites.py groups status/marks in siege, mk_* from scripts/maze-sprites.py), world size in cells
    'mk_star': ('mark_star', (0.2, 0.2)),
    'mk_bubble': ('st_bubble', (0.14, 0.14)),
    'mk_badge': ('mk_badge', (0.3, 0.3)),
    'mk_diamond': ('mk_diamond', (0.22, 0.22)),
    **{f'slam{i}': (f'fx_slam_{i}', (0.98, 0.62)) for i in range(5)},
    # replaces painted parts: tower plinth, bush for palms/reeds, leaf particle, effects (smash = hit, fog = pepper cloud, levelup = ring)
    'plinth': ('pad_duel', (0.98, 0.7)),
    'leaf': ('proj_herb_0', (0.22, 0.14)),
    **{f'fx_smash{i}': (f'fx_smash_{i}', (0.8, 0.55)) for i in range(5)},
    **{f'fx_fog{i}': (f'fx_corrosiveFog_{i}', (1.0, 0.75)) for i in range(5)},
    **{f'fx_ring{i}': (f'fx_levelup_{i}', (1.0, 0.75)) for i in range(5)},
}
# Zaunwacht card pictures (Siege skill icons), shown in the DOM card picker
ICONS = ['arrowRain', 'bagThrow', 'offKey', 'plagueProphecy', 'bannerCharge', 'revelation', 'civilService', 'greedAura', 'taxShot',
         'herbHeal', 'chamomileAura', 'clearCutting', 'holyFlame', 'lastShirt', 'rustGrease', 'nettleField', 'rustKick', 'doomMeteor',
         'fluffyArmor', 'weedKiller', 'escapeBallad', 'roar', 'endOfDays']
PROPS.update({f'ic_{n}': (f'icon_{n}', (0.6, 0.6)) for n in ICONS})
TILES = ['tex_grass', 'tex_lush', 'tex_dirt', 'tex_sand', 'tex_water', 'tex_cobble', 'tex_mud', 'tex_hay', 'tex_darkstone',
         'tex_edge_water_n', 'tex_edge_water_s', 'tex_edge_water_w', 'tex_edge_water_e']


# Figures Siege does not have (the raven), cut from their own HerpDerp sheets
OWN = pathlib.Path(__file__).resolve().parent.parent / 'art' / 'herpderp-maze'


def main(src: pathlib.Path, ss: int, fmt: str) -> None:
    global SS, U
    SS, U = ss, CS * ss
    if not (src / 'manifest.json').is_file():
        sys.exit(f'error: {src}/manifest.json not found. Pass the HerpDerp folder of the siege repo, e.g. ../siege/client/assets/herpderp')
    man = json.loads((src / 'manifest.json').read_text())
    own = json.loads((OWN / 'manifest.json').read_text())
    man.update(own)
    out: dict[str, tuple[Image.Image, float, float]] = {}

    def load(name: str) -> Image.Image:
        return Image.open((OWN if name in own else src) / (name + '.png')).convert('RGBA')

    def meta(name: str) -> dict:
        im = None
        m = man.get(name)
        if m is None:
            im = load(name)
            m = {'w': im.width, 'h': im.height, 'ax': im.width / 2, 'ay': im.height - 1, 'ss': 2}
        return m

    def put(key: str, name: str, scale: float) -> None:
        """Scale one source frame by `scale` (output px per source design px)."""
        m = meta(name)
        im = load(name)
        k = scale / float(m.get('ss') or 1)
        w, h = max(1, round(im.width * k)), max(1, round(im.height * k))
        out[key] = (im.resize((w, h), Image.LANCZOS), m.get('ax', im.width / 2) * k, m.get('ay', im.height - 1) * k)

    def char_scale(fig: str, cells: float) -> float:
        """Scale that makes the idle frame `cells` tall, but never wider than FIG_MAXW"""
        m = meta(fig + '_idle' if fig + '_idle' in man else fig + '_idle1')
        ss = float(m.get('ss') or 1)
        return min(cells * U / (m['h'] / ss), FIG_MAXW * U / (m['w'] / ss))

    def frames(fig: str, kind: str, n: int) -> list[str]:
        have = sorted((k for k in man if k.startswith(f'{fig}_{kind}') and k[len(fig) + len(kind) + 1:].isdigit()),
                      key=lambda k: int(k[len(fig) + len(kind) + 1:]))
        if not have:
            return [fig + '_idle'] * n
        return [have[min(len(have) - 1, i * len(have) // n)] for i in range(n)]

    for kind, (fig, cells) in CREEPS.items():
        s = char_scale(fig, cells)
        for i, f in enumerate(frames(fig, 'walk', WALK)):
            put(f'c_{kind}_{i}', f, s)
        for i, f in enumerate(frames(fig, 'dead', DEAD)):
            put(f'c_{kind}_d{i}', f, s)
        for v in VIEWS:
            if f'{fig}_{v}_walk1' in man:
                for i, f in enumerate(frames(f'{fig}_{v}', 'walk', WALK)):
                    put(f'c_{kind}_{v}_{i}', f, s)
    for hero, fig in HEROES.items():
        s = char_scale(fig, HERO_H)
        put(f'h_{hero}_0', fig + '_idle', s)
        for i, f in enumerate(frames(fig, 'walk', WALK)):
            put(f'h_{hero}_{i + 1}', f, s)
        for v in VIEWS:
            if f'{fig}_{v}_walk1' in man:
                put(f'h_{hero}_{v}_0', f'{fig}_{v}_idle1', s)
                for i, f in enumerate(frames(f'{fig}_{v}', 'walk', WALK)):
                    put(f'h_{hero}_{v}_{i + 1}', f, s)
    for tw, fig in TOWERS.items():
        m = meta(fig + '_idle')
        dw, dh = m['w'] / float(m.get('ss') or 1), m['h'] / float(m.get('ss') or 1)
        s = min(TOWER_H * U / dh, TOWER_MAXW * U / dw)
        put(f'f_{tw}', fig + '_idle', s)
    for key, (name, (bw, bh)) in PROPS.items():
        m = meta(name)
        dw, dh = m['w'] / float(m.get('ss') or 1), m['h'] / float(m.get('ss') or 1)
        put(key, name, min(bw * U / dw, bh * U / dh))
    for t in TILES:
        im = load(t)
        out[t] = (im.resize((U, U), Image.LANCZOS), 0, 0)

    # shelf packer, tallest first, 2 px gutter; a full page (4096 px, the common GPU limit) opens the next sheet
    W = 2048 if SS <= 2 else 4096
    MAX_H = 4096
    order = sorted(out, key=lambda k: -out[k][0].height)
    x = y = row = page = 0
    pos = {}
    heights = []
    for k in order:
        im = out[k][0]
        if x + im.width + 2 > W:
            x, y, row = 0, y + row + 2, 0
        if y + im.height > MAX_H:
            heights.append(y if x == 0 else y + row)
            x = y = row = 0
            page += 1
        pos[k] = (page, x, y)
        x += im.width + 2
        row = max(row, im.height)
    heights.append(y + row)
    sheets = [Image.new('RGBA', (W, h), (0, 0, 0, 0)) for h in heights]
    data = {'ss': SS, 'pages': len(sheets), 'frames': {}}
    for k in sorted(out):
        im, ax, ay = out[k]
        pg, px, py = pos[k]
        sheets[pg].paste(im, (px, py))
        fr = {'x': px, 'y': py, 'w': im.width, 'h': im.height, 'ax': round(ax, 1), 'ay': round(ay, 1)}
        if pg:
            fr['p'] = pg
        data['frames'][k] = fr
    dst = pathlib.Path(__file__).resolve().parent.parent / 'src' / 'render' / 'herpderp'
    dst.mkdir(parents=True, exist_ok=True)
    for pg, sheet in enumerate(sheets):
        name = 'sprites' + (str(pg + 1) if pg else '')
        # reduced palette (224 colours keeps the 4096 px sheet under 3 MB as PNG; 256 would be 3.2 MB)
        q = sheet.quantize(colors=COLORS, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        if fmt == 'webp':
            # the same pixels as the PNG, lossless WebP is about 13 % smaller (ZAU-44); lossy WebP blurs the edges and is larger
            q.convert('RGBA').save(dst / (name + '.webp'), lossless=True, quality=100, method=6)
        else:
            q.save(dst / (name + '.png'), optimize=True)
    (dst / 'sprites.json').write_text(json.dumps(data, separators=(',', ':')) + '\n')
    sheet = sheets[-1]
    print(f'{len(out)} frames, {len(sheets)} sheet(s), heights {heights}')


if __name__ == '__main__':
    default = pathlib.Path(__file__).resolve().parent.parent.parent / 'siege' / 'client' / 'assets' / 'herpderp'
    ap = argparse.ArgumentParser(description='Builds the HerpDerp sprite atlas for the board.')
    ap.add_argument('src', nargs='?', type=pathlib.Path, default=default, help=f'HerpDerp folder of the siege repo (default {default})')
    ap.add_argument('--ss', type=int, default=SS, help='supersample factor (must match SS in src/render/textures.ts)')
    ap.add_argument('--format', choices=['png', 'webp'], default='webp')
    a = ap.parse_args()
    main(a.src, a.ss, a.format)
