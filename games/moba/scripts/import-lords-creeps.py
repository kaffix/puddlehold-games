#!/usr/bin/env python3
"""Copies the Sultanate units of ledestru/lords (client/assets/factions) into the HerpDerp set as
the Morast lane creeps, scaled to the height of the Mumpitz creeps they mirror.

    python3 scripts/import-lords-creeps.py ../lords
"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HD = os.path.join(ROOT, 'client/assets/herpderp')
# lords key -> (dotp key, reference sprite whose idle height the creep takes)
MAP = {'or_footman': ('palaceGuard', 'peasant'), 'or_archer': ('bazaarArcher', 'monk'), 'or_siege': ('camelRam', 'catapult')}

def painted_h(path):
    a = np.array(Image.open(path).convert('RGBA'))[..., 3] > 127
    ys = np.nonzero(a.any(1))[0]
    return ys[-1] - ys[0] + 1


def shrink(art, f):
    a = np.array(art).astype(np.float32)
    W, H = max(1, round(art.width * f)), max(1, round(art.height * f))
    pm = a.copy(); pm[..., :3] *= pm[..., 3:] / 255
    sm = np.array(Image.fromarray(pm.astype(np.uint8), 'RGBA').resize((W, H), Image.BOX)).astype(np.float32)
    al = sm[..., 3]
    keep = al > 110
    rgb = np.where(keep[..., None], sm[..., :3] * 255 / np.maximum(al[..., None], 1), 0).clip(0, 255).astype(np.uint8)
    rgb = np.array(Image.fromarray(rgb, 'RGB').quantize(48, method=Image.Quantize.MEDIANCUT).convert('RGB'))
    edge = keep & ~ndimage.binary_erosion(keep, border_value=0)
    rgb[edge] = (24, 14, 16)
    return Image.fromarray(np.dstack([rgb, keep * 255]).astype(np.uint8), 'RGBA')


def copy_set(src, lm, man, old, new, ref):
    ref_h = painted_h(os.path.join(HD, ref + '_idle1.png'))
    own_h = painted_h(os.path.join(src, old + '_idle1.png'))
    # Only shrink, never blow up pixel art; a shrink goes through the same box filter,
    # palette and dark outline as the sheet cutter so the pixel grid stays clean.
    f = min(1.0, ref_h / own_h)
    n = 0
    for k, e in lm.items():
        if not k.startswith(old + '_'): continue
        im = Image.open(os.path.join(src, e.get('file') or k + '.png')).convert('RGBA')
        art = im.resize((im.width // 2, im.height // 2), Image.NEAREST)
        if f < 0.97: art = shrink(art, f)
        W, H = art.size
        big = art.resize((W * 2, H * 2), Image.NEAREST)
        name = new + k[len(old):]
        big.quantize(64, method=Image.Quantize.FASTOCTREE).save(os.path.join(HD, name + '.png'), optimize=True)
        man[name] = {'w': big.width, 'h': big.height, 'ax': round(e['ax'] * f / 2) * 2, 'ay': round(e['ay'] * f / 2) * 2, 'left': False, 'ss': 2.0, 'ss0': 2}
        n += 1
    # bare idle key: health bar height and the "has a sheet" test
    Image.open(os.path.join(HD, new + '_idle1.png')).save(os.path.join(HD, new + '_idle.png'), optimize=True)
    man[new + '_idle'] = dict(man[new + '_idle1'])
    print(old, '->', new, n, 'frames, scale %.2f' % f)


def main(lords):
    src = os.path.join(lords, 'client/assets/factions')
    lm = json.load(open(os.path.join(src, 'manifest.json')))
    man = json.load(open(os.path.join(HD, 'manifest.json')))
    for old, (new, ref) in MAP.items(): copy_set(src, lm, man, old, new, ref)
    json.dump(man, open(os.path.join(HD, 'manifest.json'), 'w'), indent=1)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '../lords'))
