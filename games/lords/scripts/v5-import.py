#!/usr/bin/env python3
"""Cuts hand-checked HerpDerp v5 deliveries (HD3 format: <name>.json + <name>-2x.png, frames at 1x)
from art/sheets/v5/ into client/assets/factions, replacing the sheet-import.py frames of the same keys.

    python3 scripts/v5-import.py            # every delivery in art/sheets/v5 (run last by npm run sprites:factions)

The deliveries are already pixel art on an exact 2x grid, so they are copied 1:1 instead of being
rescaled and re-quantised like the raw ChatGPT sheets. Anchors follow the Siege rule: ay = lowest
opaque 2x row - 3, ax = centre of the lower body half, so they stand like the Kingdom units.
"""
import glob, json, os, re
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'art/sheets/v5')
OUT = os.path.join(ROOT, 'client/assets/factions')


def main():
    man_p = os.path.join(OUT, 'manifest.json')
    man = json.load(open(man_p))
    n = 0
    for js in sorted(glob.glob(os.path.join(SRC, '*.json'))):
        meta = json.load(open(js, encoding='utf-8-sig'))
        sheet = Image.open(js[:-5] + '-2x.png').convert('RGBA')
        # an animation may come with fewer frames than the old sheet had: drop the leftovers
        new = {f['name'] for f in meta['frames']}
        anims = {re.sub(r'\d+$', '', k) for k in new}
        for k in [k for k in man if k not in new and re.sub(r'\d+$', '', k) in anims and k[-1].isdigit()]:
            p = os.path.join(OUT, k + '.png')
            if os.path.exists(p): os.remove(p)
            del man[k]
        for f in meta['frames']:
            c = sheet.crop((f['x'] * 2, f['y'] * 2, (f['x'] + f['w']) * 2, (f['y'] + f['h']) * 2))
            a = np.array(c)[..., 3] > 0
            rows = np.nonzero(a.any(1))[0]
            top, bot = rows.min(), rows.max()
            xs = np.nonzero(a[(top + bot) // 2:bot + 1])[1]
            c.save(os.path.join(OUT, f['name'] + '.png'), optimize=True)
            man[f['name']] = {'w': c.width, 'h': c.height, 'ax': int(round(xs.mean())), 'ay': int(bot - 3),
                              'left': False, 'ss': 2.0, 'ss0': 2}
            n += 1
        # the idle pose without number is the first idle frame (as sheet-import.py does)
        for f in meta['frames']:
            if f['name'].endswith('_idle1') and f['name'].count('_') == 2:
                k = f['name'][:-1]
                Image.open(os.path.join(OUT, f['name'] + '.png')).save(os.path.join(OUT, k + '.png'), optimize=True)
                man[k] = dict(man[f['name']])
    json.dump(dict(sorted(man.items())), open(man_p, 'w'), indent=1)
    print('v5 frames', n)


if __name__ == '__main__':
    main()
