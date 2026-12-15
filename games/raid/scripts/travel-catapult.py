"""Travel catapult (Lande unter fast travel, sprite key "wegkreuz"): portrait and layout sprite.

Composed from HerpDerp atlas sprites (the siege catapult and a hay bale to land in), not drawn.
In the world the renderer animates the same parts (render.ts drawTravelCatapult); this still
image is for the talk window and prop layout. Writes scripts/extra/wegkreuz.png + manifest entry.
Run: python3 scripts/travel-catapult.py, then rebuild the extra atlas sheet (world-2.webp).
"""
import json
import os
from PIL import Image

R = os.path.join(os.path.dirname(__file__), '..')
ATLAS = os.path.join(R, 'public/assets/atlas/')
EXTRA = os.path.join(R, 'scripts/extra/')
# In-game scales (render.ts): catapult 1.25, hay 0.8 of their atlas size.
CAT, HAY = 1.25, 0.8

at = json.load(open(ATLAS + 'atlas.json'))
sheets = {}


def spr(key):
    v = at['sprites'][key]
    f = at['files'][v['f']]
    if f not in sheets:
        sheets[f] = Image.open(ATLAS + f).convert('RGBA')
    return sheets[f].crop((v['x'], v['y'], v['x'] + v['w'], v['y'] + v['h'])), v['ax'], v['ay']


cat, cax, cay = spr('catapult_idle1')
hay, hax, hay_ay = spr('hay')
# Keep the catapult at its own pixels; scale the hay relative to it.
k = HAY / CAT
hay = hay.resize((round(hay.width * k), round(hay.height * k)), Image.LANCZOS)
hax, hay_ay = hax * k, hay_ay * k
# Hay bale to the right of the catapult and a little behind (same offsets as the renderer).
# Renderer: hay at (+1, -1) tiles = 64 screen px right = 128 atlas px, in catapult pixels / CAT.
hx, hy = cax + 128 / CAT, cay
W = int(max(cat.width, hx - hax + hay.width)) + 2
H = cat.height + 2
img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
img.alpha_composite(hay, (int(hx - hax), int(hy - hay_ay)))
img.alpha_composite(cat, (0, 0))
img.save(EXTRA + 'wegkreuz.png')
man_p = EXTRA + 'manifest.json'
man = json.load(open(man_p))
man['wegkreuz'] = {'w': W, 'h': H, 'ax': cax, 'ay': cay, 'left': False, 'ss': 2, 'ss0': 2, 'file': 'wegkreuz.png', 'own': 'atlas', 'hq': True}
with open(man_p, 'w') as f:
    json.dump(man, f, indent=1)
print('wegkreuz', W, H)
