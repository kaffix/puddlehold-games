#!/usr/bin/env python3
"""Checks that every figure keeps its height across all its frames (HerpDerp v6).

    python3 tools/size-check.py [-v]

Measures the body height in world px (feet to the topmost figure pixel near the feet column, so
a flag, a staff or a raised sword off to the side does not count) and compares:

- every hero source with the hero's own standing frame: the empty-fist frames (<hero>_gear_*,
  standing in each view) and the three combat poses (combatpose.ts, ready pose and strike);
- for every figure in the atlas: idle and walk in each view, attack, cast and hit against its
  standing side frame.

Also checks that no idle or walk frame is far wider or narrower than its cycle.

Exits 1 when a figure jumps in size. Run in CI (pages.yml); the jump came back more than once.
"""
import collections
import json
import os
import re
import sys

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ATLAS = os.path.join(ROOT, 'public', 'assets', 'atlas')
POSES_TS = os.path.join(ROOT, 'src', 'engine', 'combatpose.ts')
HEROES_DIR = os.path.join(ROOT, 'src', 'assets', 'heroes')

ALPHA = 128
HALF = 7  # world px either side of the feet column

# Heroes: their own frames, empty-fist frames and combat poses must match closely.
HERO_TOL = 0.08
# Every figure: the same pose in another view or animation. Wider, since walking bobs, a crouch
# is lower and four-legged animals look taller from the front.
POSE_TOL = {'idle': 0.16, 'walk': 0.16, 'attack': 0.2, 'cast': 0.25, 'special': 0.25, 'hit': 0.22}
# Checked by eye (2026-11-04): these differ because of the pose, not the scale.
ALLOWED = {
    'rat': {'n_idle', 'n_walk', 's_idle', 's_walk'},  # sits up when seen from front or back
    'pig': {'n_idle', 'n_walk'},  # head up towards the viewer
    'wolf': {'n_walk'},  # four legs seen from behind
    'angryGoose': {'side_attack', 'side_special'},  # neck stretched forward to bite
    'chicken': {'side_attack'},  # pecks the ground
    'wyrm': {'side_walk'},  # crawls flat
    'snake': {'side_walk'},  # slithers flat
}

FRAME = re.compile(r'^(.*?)_(?:(s|se|ne|n)_)?(idle|walk|attack|cast|hit|special)(\d+)(_p\d)?$')


def body_height(img: np.ndarray, ax: float, ay: float, ss: float) -> float:
    hw = int(HALF * ss)
    win = img[:, max(0, int(ax) - hw):int(ax) + hw, 3] > ALPHA
    rows = np.nonzero(win.any(axis=1))[0]
    return (ay - rows.min()) / ss if len(rows) else 0.0


def combat_poses():
    """combatpose.ts: hero -> ([x, w, h, ax, ay, fx, fy] per pose, sheet px per world px)."""
    src = open(POSES_TS).read()
    res = float(re.search(r'const RES = ([\d.]+)', src).group(1))
    table = re.search(r'RES_OF[^=]*= \{([^}]*)\}', src)
    res_of = {k: float(v) for k, v in re.findall(r'(\w+): ([\d.]+)', table.group(1))} if table else {}
    poses = {}
    for m in re.finditer(r'^\s+(\w+): \[(\[.*\])\],$', src, re.M):
        poses[m.group(1)] = (json.loads('[' + m.group(2) + ']'), res_of.get(m.group(1), res))
    return poses


def main():
    verbose = '-v' in sys.argv
    atlas = json.load(open(os.path.join(ATLAS, 'atlas.json')))
    sheets = {}

    def px(s):
        if s['f'] not in sheets:
            sheets[s['f']] = np.array(Image.open(os.path.join(ATLAS, atlas['files'][s['f']])).convert('RGBA'))
        return sheets[s['f']][s['y']:s['y'] + s['h'], s['x']:s['x'] + s['w']]

    figs = collections.defaultdict(lambda: collections.defaultdict(list))
    for k, s in atlas['sprites'].items():
        m = FRAME.match(k)
        if m:
            fig = m.group(1) + (m.group(5) or '')
            figs[fig][(m.group(2) or 'side', m.group(3))].append(body_height(px(s), s['ax'], s['ay'], s['ss']))

    errors = []
    # A frame far wider or narrower than the rest of its idle or walk cycle held two touching
    # figures once (raubritter_walk8): the sheet cutter had merged them.
    cycles = collections.defaultdict(list)
    for k, s in atlas['sprites'].items():
        m = re.match(r'^(.*_(?:idle|walk))(\d+)$', k)
        if m:
            cycles[m.group(1)].append((k, s['w']))
    for frames in cycles.values():
        if len(frames) < 3:
            continue
        med = sorted(w for _, w in frames)[len(frames) // 2]
        errors += [f'{k}: {w} px wide, its cycle {med} px' for k, w in frames if w > med * 1.5 or w < med * 0.6]
    for fig, groups in sorted(figs.items()):
        ref = groups.get(('side', 'idle')) or groups.get(('s', 'idle'))
        if not ref:
            continue
        r = float(np.median(ref))
        for (view, anim), hs in sorted(groups.items()):
            q = float(np.median(hs)) / r
            name = f'{view}_{anim}'
            if abs(q - 1) > POSE_TOL[anim] and name not in ALLOWED.get(fig, ()):
                errors.append(f'{fig} {name}: {q:.2f} x standing height')
            elif verbose:
                print(f'  {fig} {name}: {q:.2f}')

    for hero, (poses, res) in combat_poses().items():
        own = float(np.median(figs[hero][('side', 'idle')]))
        gear = figs.get(f'{hero}_gear', {})
        for (view, anim), hs in sorted(gear.items()):
            if anim != 'idle':
                continue
            q = float(np.median(hs)) / own
            if abs(q - 1) > HERO_TOL:
                errors.append(f'{hero}_gear {view}_idle: {q:.2f} x own standing height')
            elif verbose:
                print(f'  {hero}_gear {view}_idle: {q:.2f}')
        img = np.array(Image.open(os.path.join(HEROES_DIR, f'{hero}_combat.png')).convert('RGBA'))
        # Ready pose: standing like idle. Strike: lunges a bit lower. Wind-up: fist over the head.
        for i, (name, lo, hi) in enumerate([('ready', -HERO_TOL, HERO_TOL), ('windup', -HERO_TOL, 0.15), ('strike', -0.12, HERO_TOL)]):
            x, w, h, ax, ay, _, _ = poses[i]
            q = body_height(img[:h, x:x + w], ax, ay, res) / own
            if not lo <= q - 1 <= hi:
                errors.append(f'{hero} combat {name}: {q:.2f} x own standing height')
            elif verbose:
                print(f'  {hero} combat {name}: {q:.2f}')

    if errors:
        print('Figures jump in size or width:')
        for e in errors:
            print('  ' + e)
        sys.exit(1)
    print(f'size check: {len(figs)} figures ok')


if __name__ == '__main__':
    main()
