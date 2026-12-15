#!/usr/bin/env python3
"""Cuts the empty-fist hero sheets (art/chatgpt-raid/heroes-empty/<hero>.png) into Raid sprites.

    python3 tools/cut-hero-gear.py [--debug DIR]
    python3 tools/add-gpt-atlas.py lancelot_gear jeanne_gear ...

Each sheet is 1536x1024 with 5 rows: walk 8, punch 6 (unused), hit 2, idle 4, dead 4, facing right;
the hands hold nothing, so the game can draw the equipped weapon into the fist (as in Diablo 2).
Frames keep their raw pixels (always use the raw sprites); `ss` makes the figure as tall
as the hero's own atlas sprite. Output: scripts/extra/<hero>_gear_<anim><n>.png + manifest.json,
and src/engine/gearfists.ts with the fist of every frame (found by its skin colour).
"""
import importlib.util
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
SRC = os.path.join(ROOT, 'art', 'chatgpt-raid', 'heroes-empty')
OUT = os.path.join(ROOT, 'scripts', 'extra')
ATLAS = os.path.join(ROOT, 'public', 'assets', 'atlas', 'atlas.json')
FISTS_TS = os.path.join(ROOT, 'src', 'engine', 'gearfists.ts')

spec = importlib.util.spec_from_file_location('cut', os.path.join(HERE, 'cut-gpt-sheets.py'))
cut = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cut)

HEROES = ['lancelot', 'jeanne', 'robin', 'hildegard', 'karl', 'barde', 'nostradamus', 'papst', 'glyphosat', 'kuschelbaer']
ALPHA = 128  # figure pixels are alpha ~250, the haze some sheets carry stays below this


def skin(img: np.ndarray, loose=False) -> np.ndarray:
    r, g, b = (img[..., i].astype(int) for i in range(3))
    if loose:  # a darker gauntlet seen from behind
        return (img[..., 3] > ALPHA) & (r > 190) & (r - g > 40) & (r - g < 125) & (g - b > 12) & (b > 55)
    # Skin, not the cream robes or tan leather some heroes wear.
    return (img[..., 3] > ALPHA) & (r > 195) & (r - g > 40) & (r - g < 112) & (g - b > 12) & (g - b < 70) & (b > 95)


def find_fist(img: np.ndarray, ax: int, ay: int, anim: str, loose=False):
    """Centre of the fist relative to the feet: the biggest skin blob below the head, the most
    forward one breaking ties (the punch frames hold it far out in front)."""
    h = img.shape[0]
    lab, n = ndimage.label(skin(img, loose))
    blobs = []
    for i in range(1, n + 1):
        ys, xs = np.nonzero(lab == i)
        if len(xs) >= 40:
            blobs.append((len(xs), xs.min(), xs.max(), ys.min(), ys.max(), xs.mean(), ys.mean()))
    # The face: the biggest skin patch reaching up into the head. Bits of cheek or chin cut off
    # by a beard or mouth line sit right under it and are skipped.
    heads = [b for b in blobs if b[3] < h * 0.36]
    face = max(heads) if heads else None
    best = None
    for b in blobs:
        if b[3] < h * (0.36 if anim == 'attack' else 0.45):
            continue
        if face and b[1] >= face[1] and b[2] <= face[2] and b[3] <= face[4] + h * 0.04:
            continue
        if best is None or b[0] > best[0]:
            best = (b[0], b[5], b[6])
    if best is None:
        return None
    return round(best[1] - ax, 1), round(best[2] - ay, 1)


def sheet_px(atlas, key: str) -> np.ndarray:
    s = atlas['sprites'][key]
    im = Image.open(os.path.join(os.path.dirname(ATLAS), atlas['files'][s['f']])).convert('RGBA')
    return np.array(im.crop((s['x'], s['y'], s['x'] + s['w'], s['y'] + s['h'])))


def body_height(img: np.ndarray, ax: int, ay: int, half: int) -> int:
    """Feet to the topmost figure pixel within `half` px of the feet column."""
    win = img[:, max(0, ax - half):ax + half, 3] > ALPHA
    return ay - int(np.nonzero(win.any(axis=1))[0].min())


VIEWS = ['s', 'se', 'ne', 'n']
DIR_ROWS = [('walk', 8), ('hit', 2), ('idle', 4)]
DIR_SRC = os.path.join(ROOT, 'art', 'chatgpt-raid', 'heroes-dir')


def cut_view(hero: str, view: str, ss: float, manifest: dict, debug):
    """Directional sheet <hero>_<view>.png (walk 8, hit 2, idle 4) -> <hero>_gear_<view>_<anim><n>,
    at the side view's height. Returns the fists found."""
    path = os.path.join(DIR_SRC, f'{hero}_{view}.png')
    fig = f'{hero}_gear_{view}'
    if not os.path.exists(path):
        return {}
    a = np.array(Image.open(path).convert('RGBA'))
    a[..., 3][a[..., 3] <= ALPHA] = 0
    rows, cut.ROWS = cut.ROWS, DIR_ROWS
    try:
        boxes = cut.frames_of(a)
    finally:
        cut.ROWS = rows
    # ChatGPT drew these a bit bigger than the side sheet: scale the standing figure to the
    # side view's height in world px.
    side_h = float(np.median([m['h'] / m['ss'] for k, m in manifest.items() if k.startswith(f'{hero}_gear_idle')]))
    idle_h = [int(np.ptp(np.nonzero((a[y0:y1, x0:x1, 3] > 0).any(axis=1))[0])) + 1 for (x0, y0, x1, y1) in boxes['idle']]
    ss = round(float(np.median(idle_h)) / side_h, 3)
    fists = {}
    dbg = []
    for anim, bs in boxes.items():
        keys = []
        for i, (x0, y0, x1, y1) in enumerate(bs):
            img = a[y0:y1, x0:x1]
            ys, xs = np.nonzero(img[..., 3] > 0)
            img = img[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
            k = f'{fig}_{anim}{i + 1}'
            ax, ay = cut.foot_anchor(img, False)
            Image.fromarray(img).save(os.path.join(OUT, f'{k}.png'), optimize=True)
            manifest[k] = {'w': int(img.shape[1]), 'h': int(img.shape[0]), 'ax': ax, 'ay': ay, 'left': False, 'ss': ss}
            f = find_fist(img, ax, ay, anim) or find_fist(img, ax, ay, anim, True)
            if f:
                fists[k] = [round(f[0] / ss, 1), round(f[1] / ss, 1)]
            keys.append(k)
            if debug:
                dbg.append((img, ax, ay, f))
        for i, k in enumerate(keys):
            if k not in fists:
                near = [fists[keys[j % len(keys)]] for j in (i - 1, i + 1) if keys[j % len(keys)] in fists]
                if near:
                    fists[k] = [round(sum(v[0] for v in near) / len(near), 1), round(sum(v[1] for v in near) / len(near), 1)]
    if debug:
        W = sum(im.shape[1] + 6 for im, *_ in dbg)
        H = max(im.shape[0] for im, *_ in dbg)
        out = Image.new('RGBA', (W, H), (60, 90, 60, 255))
        d = ImageDraw.Draw(out)
        x = 0
        for im, ax, ay, f in dbg:
            out.alpha_composite(Image.fromarray(im), (x, H - im.shape[0]))
            if f:
                cx, cy = x + ax + f[0], H - im.shape[0] + ay + f[1]
                d.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], outline=(0, 255, 255, 255), width=2)
            x += im.shape[1] + 6
        out.save(os.path.join(debug, f'{hero}_{view}.png'))
    print(f'  {view:2s} ss={ss:5.2f} frames={sum(len(b) for b in boxes.values())} fists={len(fists)}')
    return fists


def main():
    debug = sys.argv[sys.argv.index('--debug') + 1] if '--debug' in sys.argv else None
    with open(ATLAS) as f:
        atlas = json.load(f)
    path = os.path.join(OUT, 'manifest.json')
    with open(path) as f:
        manifest = {k: v for k, v in json.load(f).items() if not any(k.startswith(h + '_gear_') for h in HEROES)}
    fists = {}
    for hero in HEROES:
        fig = f'{hero}_gear'
        for old in os.listdir(OUT):
            if old.startswith(fig + '_') and old.endswith('.png'):
                os.remove(os.path.join(OUT, old))
        a = np.array(Image.open(os.path.join(SRC, f'{hero}.png')).convert('RGBA'))
        a[..., 3][a[..., 3] <= ALPHA] = 0
        boxes = cut.frames_of(a)
        frames = {}
        # The punch row stays unused: strikes have their own combat poses (combatpose.ts).
        boxes.pop('attack')
        for anim, bs in boxes.items():
            for i, (x0, y0, x1, y1) in enumerate(bs):
                img = a[y0:y1, x0:x1]
                ys, xs = np.nonzero(img[..., 3] > 0)
                frames[f'{fig}_{anim}{i + 1}'] = img[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        # Scale by body height (feet to the top of the head above them), so a flag or staff
        # sticking up from the old frames does not count.
        own = [body_height(sheet_px(atlas, k), s['ax'], s['ay'], 20) / s['ss'] for k, s in atlas['sprites'].items() if k.startswith(f'{hero}_idle')]
        mine = [body_height(im, *cut.foot_anchor(im, False), 25) for k, im in frames.items() if k.startswith(f'{fig}_idle')]
        ss = round(float(np.median(mine)) / float(np.median(own)), 3)
        sheet = []
        for k, img in frames.items():
            anim = k[len(fig) + 1:].rstrip('0123456789')
            ax, ay = cut.foot_anchor(img, anim == 'dead' and not k.endswith('dead1'))
            Image.fromarray(img).save(os.path.join(OUT, f'{k}.png'), optimize=True)
            manifest[k] = {'w': int(img.shape[1]), 'h': int(img.shape[0]), 'ax': ax, 'ay': ay, 'left': False, 'ss': ss}
            fist = None if anim == 'dead' else find_fist(img, ax, ay, anim)
            if fist:
                fists[k] = [round(fist[0] / ss, 1), round(fist[1] / ss, 1)]
            sheet.append((k, img, ax, ay, fist))
        # A frame where no fist was found (hidden behind the beard, say) takes its neighbours' mean.
        for anim, bs in boxes.items():
            keys = [f'{fig}_{anim}{i + 1}' for i in range(len(bs))]
            if anim == 'dead':
                continue
            for i, k in enumerate(keys):
                if k in fists:
                    continue
                near = [fists[keys[j % len(keys)]] for j in (i - 1, i + 1) if keys[j % len(keys)] in fists]
                if near:
                    fists[k] = [round(sum(v[0] for v in near) / len(near), 1), round(sum(v[1] for v in near) / len(near), 1)]
        missing = [k for k, *_ in sheet if k not in fists and '_dead' not in k]
        print(f'{hero:12s} ss={ss:5.2f} frames={len(frames)} no fist: {missing}')
        for view in VIEWS:
            fists.update(cut_view(hero, view, ss, manifest, debug))
        if debug:
            os.makedirs(debug, exist_ok=True)
            W = sum(im.shape[1] + 6 for _, im, *_ in sheet)
            H = max(im.shape[0] for _, im, *_ in sheet)
            out = Image.new('RGBA', (W, H), (60, 90, 60, 255))
            d = ImageDraw.Draw(out)
            x = 0
            for k, im, ax, ay, fist in sheet:
                out.alpha_composite(Image.fromarray(im), (x, H - im.shape[0]))
                if fist:
                    cx, cy = x + ax + fist[0], H - im.shape[0] + ay + fist[1]
                    d.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], outline=(0, 255, 255, 255), width=2)
                x += im.shape[1] + 6
            out.save(os.path.join(debug, f'{hero}.png'))
    with open(path, 'w') as f:
        json.dump(manifest, f, indent=1, sort_keys=True)
    body = ',\n'.join(f'  {k}: [{v[0]}, {v[1]}]' for k, v in sorted(fists.items()))
    with open(FISTS_TS, 'w') as f:
        f.write('// Generated by tools/cut-hero-gear.py: the fist of every empty-fist hero frame\n'
                '// (<hero>_gear_<anim><n>), relative to the feet in world px, facing right.\n\n'
                'export const GEAR_FISTS: Record<string, [number, number]> = {\n' + body + ',\n};\n')


if __name__ == '__main__':
    main()
